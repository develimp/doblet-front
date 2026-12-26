const apiUrl = Cypress.expose('apiUrl')

let token
let baselineSupplierIds = []

const authHeaders = () => ({ Authorization: `Bearer ${token}` })

const fillInput = (label, value) => {
  cy.get(`.q-dialog input[aria-label="${label}"]`)
    .focus()
    .invoke('val', '')
    .trigger('input')
    .trigger('change')
    .should('have.value', '')
    .type(value)
    .should('have.value', value)
}

const rowByName = (name) =>
  cy
    .get('tbody tr')
    .filter((_, element) => Cypress.$(element).find('td').first().text().trim() === name)

const expectSupplierRow = (name, cells) => {
  rowByName(name)
    .should('have.length', 1)
    .within(() => {
      cells.forEach((text, index) => {
        cy.get('td').eq(index).should('have.text', text)
      })
      cy.get('td').eq(6).find('button').should('have.length', 1)
    })
}

describe('Supplier List', () => {
  before(() => {
    cy.env(['userEmail', 'userPassword']).then((env) => {
      cy.request('POST', `${apiUrl}/login`, {
        email: env.userEmail,
        password: env.userPassword,
      }).then((response) => {
        token = response.body.token
      })
    })
  })

  beforeEach(() => {
    cy.viewport(1280, 900)
    cy.intercept('GET', '**/suppliers*').as('getSuppliers')
    cy.login()
    cy.visit('/#/supplier/list')
    cy.wait('@getSuppliers')
    cy.contains('tbody tr', 'Stark Industries').should('be.visible')

    cy.request({
      url: `${apiUrl}/suppliers`,
      headers: authHeaders(),
    }).then((response) => {
      baselineSupplierIds = response.body.map((supplier) => supplier.id)
    })
  })

  afterEach(() => {
    if (!token) return

    cy.request({
      url: `${apiUrl}/suppliers`,
      headers: authHeaders(),
    }).then((response) => {
      const created = response.body.filter((supplier) => !baselineSupplierIds.includes(supplier.id))
      return cy.wrap(created).each((supplier) => {
        cy.request({
          method: 'DELETE',
          url: `${apiUrl}/suppliers/${supplier.id}`,
          headers: authHeaders(),
        })
      })
    })
  })

  it('creates a new supplier', () => {
    const bodies = []
    let createdId
    const payload = {
      name: 'Wayne Enterprises',
      nif: 'B12345679',
      address: '1007 Mountain Drive, Gotham City',
      phoneNumber: '600555111',
      email: 'contact@wayneenterprises.com',
      description: 'proveïdor de tecnologia',
    }

    cy.intercept('POST', '**/suppliers', (request) => {
      bodies.push(request.body)
      request.continue()
    }).as('createSupplier')

    cy.contains('button', 'Nou proveïdor').click()
    cy.contains('.q-dialog', 'Afegir nou proveïdor').should('be.visible')

    fillInput('Nom *', payload.name)
    fillInput('NIF', payload.nif)
    fillInput('Adreça', payload.address)
    fillInput('Telèfon', payload.phoneNumber)
    fillInput('Email', payload.email)
    fillInput('Descripció', payload.description)
    cy.contains('.q-dialog button', 'Guardar').click()

    cy.wait('@createSupplier').then((interception) => {
      expect(interception.response.statusCode).to.eq(200)
      createdId = interception.response.body.id
      expect(createdId).to.be.a('number')
    })
    cy.get('.q-dialog').should('not.exist')
    cy.wait('@getSuppliers')

    cy.then(() => {
      expect(bodies).to.have.length(1)
      expect(bodies[0]).to.deep.equal(payload)
    })
    cy.get('tbody tr').should('have.length', baselineSupplierIds.length + 1)
    expectSupplierRow(payload.name, [
      payload.name,
      payload.nif,
      payload.address,
      payload.phoneNumber,
      payload.email,
      payload.description,
    ])

    cy.then(() =>
      cy.request({
        url: `${apiUrl}/suppliers/${createdId}`,
        headers: authHeaders(),
      }),
    ).then((response) => {
      expect(response.body).to.deep.include(payload)
    })
  })

  it('updates an existing supplier', () => {
    let createdId
    const bodies = []
    let requestedUrl
    const initialPayload = {
      name: 'LexCorp',
      nif: 'B87654329',
      address: '1 LexCorp Plaza, Metropolis',
      phoneNumber: '600555222',
      email: 'info@lexcorp.com',
      description: 'proveïdor inicial',
    }
    const updatedPayload = {
      name: 'WayneTech',
      nif: 'B87654320',
      address: '1007 Mountain Drive, Gotham City',
      phoneNumber: '600555333',
      email: 'info@waynetech.com',
      description: 'proveïdor modificat',
    }

    cy.request({
      method: 'POST',
      url: `${apiUrl}/suppliers`,
      headers: authHeaders(),
      body: initialPayload,
    }).then((response) => {
      createdId = response.body.id
    })
    cy.reload()
    cy.wait('@getSuppliers')
    expectSupplierRow(initialPayload.name, [
      initialPayload.name,
      initialPayload.nif,
      initialPayload.address,
      initialPayload.phoneNumber,
      initialPayload.email,
      initialPayload.description,
    ])

    cy.intercept('PATCH', '**/suppliers/*', (request) => {
      bodies.push(request.body)
      requestedUrl = request.url
      request.continue()
    }).as('updateSupplier')

    rowByName(initialPayload.name).find('button').first().click()
    cy.contains('.q-dialog', 'Editar proveïdor').should('be.visible')

    cy.get('.q-dialog input[aria-label="Nom *"]').should('have.value', initialPayload.name)
    cy.get('.q-dialog input[aria-label="NIF"]').should('have.value', initialPayload.nif)
    cy.get('.q-dialog input[aria-label="Adreça"]').should('have.value', initialPayload.address)
    cy.get('.q-dialog input[aria-label="Telèfon"]').should('have.value', initialPayload.phoneNumber)
    cy.get('.q-dialog input[aria-label="Email"]').should('have.value', initialPayload.email)
    cy.get('.q-dialog input[aria-label="Descripció"]').should(
      'have.value',
      initialPayload.description,
    )

    fillInput('Nom *', updatedPayload.name)
    fillInput('NIF', updatedPayload.nif)
    fillInput('Adreça', updatedPayload.address)
    fillInput('Telèfon', updatedPayload.phoneNumber)
    fillInput('Email', updatedPayload.email)
    fillInput('Descripció', updatedPayload.description)
    cy.contains('.q-dialog button', 'Actualitzar').click()

    cy.wait('@updateSupplier').then((interception) => {
      expect(interception.response.statusCode).to.eq(204)
    })
    cy.get('.q-dialog').should('not.exist')
    cy.wait('@getSuppliers')

    cy.then(() => {
      expect(bodies).to.have.length(1)
      expect(bodies[0]).to.deep.equal(updatedPayload)
      expect(requestedUrl).to.contain(`/suppliers/${createdId}`)
    })
    cy.get('tbody tr').should('have.length', baselineSupplierIds.length + 1)
    rowByName(initialPayload.name).should('have.length', 0)
    expectSupplierRow(updatedPayload.name, [
      updatedPayload.name,
      updatedPayload.nif,
      updatedPayload.address,
      updatedPayload.phoneNumber,
      updatedPayload.email,
      updatedPayload.description,
    ])

    cy.then(() =>
      cy.request({
        url: `${apiUrl}/suppliers/${createdId}`,
        headers: authHeaders(),
      }),
    ).then((response) => {
      expect(response.body).to.deep.include(updatedPayload)
    })
  })
})
