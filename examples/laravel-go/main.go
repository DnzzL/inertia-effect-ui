// Laravel Go (go.laravel.com) serving the example client in examples/client.
// `go run . serve --port 8015`, with APP_KEY set and Vite's URL in public/hot.
package main

import (
	"embed"
	"io/fs"
	"os"
	"strings"
	"time"

	laravel "go.laravel.com"
	"go.laravel.com/config"
	"go.laravel.com/inertia"
	"go.laravel.com/routing"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"
)

//go:embed resources/views
var files embed.FS

func main() {
	views, _ := fs.Sub(files, "resources/views")
	laravel.Run(laravel.Options{
		Routes: laravel.Routes{Web: routes},
		Middleware: func(m *laravel.Middleware, cfg *config.Config) {
			m.Web.Append(inertia.Middleware{
				// Shared data: on every page, next to the page's own props.
				Share: func(r *web.Request) (inertia.Props, error) {
					return inertia.Props{"appName": config.From(r).App.Name}, nil
				},
				Version: version,
			})
		},
		Views: views,
	})
}

// The asset version is the build manifest's hash in a real app. Here it is
// the file inertia-version, so a test can change it as a deploy would.
func version(*web.Request) string {
	v, _ := os.ReadFile("inertia-version")
	return strings.TrimSpace(string(v))
}

func routes(route *routing.Router, cfg *config.Config) {
	route.Get("/", func(r *web.Request) *web.Response {
		return inertia.Render("Home", inertia.Props{
			"server": "Laravel Go",
			"time":   time.Now().Format(time.RFC3339Nano),
		})
	})
	route.Get("/contact", func(r *web.Request) *web.Response {
		return inertia.Render("Contact", nil)
	})
	route.Post("/contact", func(r *web.Request) *web.Response {
		if _, err := r.Validate[Contact](); err != nil {
			return web.Fail(err) // back to /contact, errors in props.errors
		}
		return web.Redirect("/")
	})
}

type Contact struct {
	Name    string `json:"name"`
	Email   string `json:"email"`
	Topic   string `json:"topic"`
	Message string `json:"message"`
	Terms   bool   `json:"terms"`
}

func (f *Contact) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Name, rule.Required),
		rule.Field(&f.Email, rule.Required, rule.Email),
		rule.Field(&f.Topic, rule.Required, rule.In("sales", "support")),
		rule.Field(&f.Terms, rule.Accepted),
	)
}
